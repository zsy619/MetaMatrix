import assert from 'node:assert/strict'
import { clampShareZoom, readSharePreview, writeSharePreview } from './sharePreviewMemory'

assert.equal(clampShareZoom(0), 0.4)
assert.equal(clampShareZoom(9), 2.5)
assert.equal(clampShareZoom(1.26), 1.3)
assert.deepEqual(readSharePreview('{"zoom":1.5,"nodeId":"n1","view":2}'), { zoom: 1.5, nodeId: 'n1', view: 2 })
assert.deepEqual(readSharePreview('nope'), { zoom: 1, nodeId: '', view: 0 })
assert.equal(readSharePreview(writeSharePreview({ zoom: 4, nodeId: 'a', view: 1 })).zoom, 2.5)

console.log('share preview memory ok')
