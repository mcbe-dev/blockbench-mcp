using System;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.ServiceProcess;
using System.Threading;
using System.Diagnostics;
using System.Text;

class Bridge : ServiceBase {
    const string NameId = "ModellingBlockbench";
    readonly SecurityIdentifier owner;
    volatile bool stopping;
    NamedPipeServerStream frontend, backend;
    Bridge(string sid) {
        owner = new SecurityIdentifier(sid);
        ServiceName = NameId;
    }
    NamedPipeServerStream Listen(string suffix) {
        var acl = new PipeSecurity();
        acl.SetAccessRuleProtection(true, false);
        acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid,null), PipeAccessRights.FullControl, AccessControlType.Deny));
        acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User, PipeAccessRights.FullControl, AccessControlType.Allow));
        acl.AddAccessRule(new PipeAccessRule(owner, PipeAccessRights.ReadWrite | PipeAccessRights.CreateNewInstance, AccessControlType.Allow));
        return new NamedPipeServerStream(NameId + suffix, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 8192, 8192, acl);
    }
    static byte[] ReadLine(Stream input) {
        var data = new MemoryStream();
        byte[] b = new byte[8192];
        while (data.Length < 1048576) {
            var op = input.BeginRead(b,0,b.Length,null,null);
            if (!op.AsyncWaitHandle.WaitOne(20000)) throw new System.TimeoutException();
            int n = input.EndRead(op);
            if(n==0) throw new EndOfStreamException();
            int end = Array.IndexOf<byte>(b,10,0,n);
            data.Write(b,0,end<0?n:end+1);
            if(end>=0) return data.ToArray();
        }
        throw new InvalidDataException();
    }
    static void Send(Stream pipe,byte[] data) {
        var op=pipe.BeginWrite(data,0,data.Length,null,null);
        if(!op.AsyncWaitHandle.WaitOne(5000)) throw new System.TimeoutException();
        pipe.EndWrite(op);
    }
    // Give every request fresh pipe instances. A disconnected .NET pipe can
    // report IsConnected == false while still requiring Disconnect().
    void Loop() {
        while(!stopping) {
            try {
                frontend.WaitForConnection();
                var request = ReadLine(frontend);
                var conn = backend.BeginWaitForConnection(null,null);
                if(!conn.AsyncWaitHandle.WaitOne(4500)) {
                    Send(frontend,Encoding.UTF8.GetBytes("{\"error\":\"Desktop agent offline. Sign in or start agent.\"}\n"));
                } else {
                    backend.EndWaitForConnection(conn);
                    Send(backend,request);
                    Send(frontend,ReadLine(backend));
                }
                ReadLine(frontend);
            } catch(Exception) {
                // Never replay a request after handing it to the desktop.
                if(stopping) return;
            } finally {
                frontend.Dispose();
                backend.Dispose();
            }
            if(stopping) return;
            backend=Listen("Agent");
            frontend=Listen("Client");
        }
    }
    protected override void OnStart(string[] args) {
        frontend=Listen("Client"); backend=Listen("Agent");
        new Thread(Loop){IsBackground=true}.Start();
    }
    protected override void OnStop() {
        stopping=true;
        frontend.Dispose(); backend.Dispose();
    }
    static void Main(string[] args) {
        if(args.Length==2 && args[0]=="--desktop"){
            var start=new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs","node.exe"),"\""+Path.Combine(args[1],"bridge.mjs")+"\" --agent");
            start.UseShellExecute=false; start.CreateNoWindow=true;
            Process.Start(start);
        } else if(args.Length==1) Run(new Bridge(args[0]));
    }
}
