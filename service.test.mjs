import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import path from 'node:path'

const cli = path.join(import.meta.dirname, 'bridge.mjs')
for (const tool of ['bb_status','bb_list','bb_list','bb_status']) {
  const reply = JSON.parse(execFileSync(process.execPath, [cli, tool], {
    encoding: 'utf8', timeout: 30000
  }))
  assert.equal(reply.transport, 'service', 'Expected the installed relay')
  if (tool === 'bb_status') assert.equal(typeof reply.data.windows, 'number')
  else assert.ok(Array.isArray(reply.data))
}
console.log('PASS successive service connections')
