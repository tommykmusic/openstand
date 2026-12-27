import assert from 'node:assert/strict';
import test from 'node:test';
import { readSib } from '../native-import/index.mjs';

// Original, synthetic regular containers. Each contains a single staff and
// measure, a C-sharp 4 quarter note at tick 0, and a half rest at tick 256.
// Each revision uses its own bar footer and pitch marker.
const examples = {
  '0045.0013': 'D1NJQkVMSVVTAABFABMAAAAAAAAAAAAAAAEAAAABAAAAIg9TSUJFTElVUwAAAAAAAAAAAAAAADoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAbS7Of1vmTLv5mWESy+NJKZF5R4BjC25whxrI8+d+wvZZ4b8FqIpHOvcfOrjoW5So6YXEmYJ2XBgJIOigGvxp2Z6bCJlAMRoocF3vscWdavjPD0nxFB0RBw==',
  '0045.0001': 'D1NJQkVMSVVTAABFAAEAAAAAAAAAAAAAAAEAAAABAAAAIg9TSUJFTElVUwAAAAAAAAAAAAAAADoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAbS7Of1vmDLr5mWESy+NJKZF5R4BjC25wd9w9/pOXdqJh+bXeUNgXak+5JOve9OWhFVacHBVJGfFjkH330cef8ibNroFzGAr6CLxVetew+qhH2ULxqcURvw==',
};

for (const [revision, fixture] of Object.entries(examples)) {
  test('reads the native pitch and rest in revision ' + revision, async () => {
    const xml = await readSib(Buffer.from(fixture, 'base64'), 'Test.sib');
    assert.deepEqual(xml.match(/<note>.*?<\/note>/g), [
      '<note><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>256</duration><voice>1</voice><type>quarter</type></note>',
      '<note><rest/><duration>512</duration><voice>1</voice><type>half</type></note>',
    ]);
    assert.match(xml, /<measure number="1" implicit="yes">/);
    assert.doesNotMatch(xml, /<forward>|<backup>|<measure number="2"/);
  });
}

test('rejects unsupported revisions and damaged native records', async () => {
  const bytes = Buffer.from(examples['0045.0013'], 'base64');
  const unsupported = Buffer.from(bytes);
  unsupported.writeUInt16BE(0x15, 12);
  await assert.rejects(readSib(unsupported), /0045\.0015/);
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(readSib(bytes), /incomplete or damaged/);
  bytes[0] = 0;
  await assert.rejects(readSib(bytes), /not a supported native Sibelius score/);
});
