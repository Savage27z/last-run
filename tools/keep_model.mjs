// node tools/keep_model.mjs <in.glb> <out.glb> <node name>... : keep only the named nodes (and what hangs under them), then drop what nothing uses.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune } from '@gltf-transform/functions';

const [input, output, ...names] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const scene = doc.getRoot().listScenes()[0];
const wanted = (n) => names.includes(n.getName());
for (const child of [...scene.listChildren()]) if (!wanted(child)) scene.removeChild(child);
await doc.transform(prune(), dedup());
await io.write(output, doc);
console.log(output, doc.getRoot().listNodes().map((n) => n.getName()).join(', '));
