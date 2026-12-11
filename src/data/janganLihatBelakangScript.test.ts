import assert from 'node:assert/strict';
import test from 'node:test';
import { JANGAN_LIHAT_BELAKANG_SCRIPT } from './janganLihatBelakangScript';
import { BUILTIN_PROJECTS } from './projects';
import { resolveContextualExpressions } from '../utils/expressionContext';
import { getSfxDurationMs } from '../utils/soundEffects';

test('Projek 4 "Jangan Lihat ke Belakang!" terdaftar dengan 2 scene & caption tepat', () => {
  const proj = BUILTIN_PROJECTS.find(
    (p) => p.id === 'jangan-lihat-ke-belakang'
  );
  assert.ok(proj, 'Projek 4 harus terdaftar di BUILTIN_PROJECTS');
  assert.equal(proj.projectNumber, 4);
  assert.equal(proj.scenes.length, 2);
  assert.equal(proj.scenes[0].id, 'bedroom-night');
  assert.equal(proj.scenes[1].id, 'under-bed-dark');
  assert.equal(proj.lines.length, JANGAN_LIHAT_BELAKANG_SCRIPT.length);
  assert.equal(
    proj.socialCaption,
    'Jangan pernah menganggap kamu tidur sendirian... karena terkadang, sesuatu yang menemanimu justru bukan manusia. 👁️'
  );
});

test('Urutan dialog Scene 1 & Scene 2 lengkap sesuai naskah horor plot twist', () => {
  const spokenTexts = JANGAN_LIHAT_BELAKANG_SCRIPT.filter(
    (l) => l.speaker !== 'none' && l.text.trim().length > 0
  ).map((l) => l.text);

  const expectedTexts = [
    'Mas... kamu dengar suara itu?',
    'Dengar. Mungkin kucing.',
    'Kita nggak punya kucing, Mas.',
    'Oh iya... mungkin tikus.',
    'Mas... itu suara siapa?',
    'Sudah, jangan takut. Kamu tunggu di sini. Aku periksa.',
    'Mas... jangan keluar.',
    'Kenapa?',
    'Karena... sejak tadi aku dengar suara itu dari dapur.',
    'Tapi sekarang... suaranya ada di bawah tempat tidur kita.',
    'Sayang... jangan bergerak.',
    'Mas... aku takut.',
    'Tenang. Kita keluar pelan-pelan.',
    'Sayang... HP-ku berbunyi.',
    'Angkat, Mas...',
    'Mas... kamu di mana? Aku masih di kamar mandi. Dari tadi aku panggil-panggil kamu...',
    'Kalau begitu... yang dari tadi berdiri di sampingku ini siapa?',
    'Mas... kamu kan yang ngajak aku tidur di sini...',
    'Sekarang... jangan bangunkan istrimu.',
  ];

  assert.deepEqual(spokenTexts, expectedTexts);
});

test('Arahan audio-visual: musik berhenti saat HP berdering, plot twist mata hitam, dan Cut To Black 2 detik', () => {
  const scene1Lines = JANGAN_LIHAT_BELAKANG_SCRIPT.filter(
    (l) => l.suggestedScene === 'bedroom-night'
  );
  assert.ok(scene1Lines.length >= 10);
  assert.equal(scene1Lines[0].introSfx, 'piring-pecah');
  assert.equal(scene1Lines[0].reactionSfx, 'detak-jam');
  assert.equal(scene1Lines[0].backsound, 'horror-night');

  const bedIntro = JANGAN_LIHAT_BELAKANG_SCRIPT.find((l) => l.id === 'p4-s2-01');
  assert.ok(bedIntro);
  assert.equal(bedIntro.suggestedScene, 'under-bed-dark');
  assert.equal(bedIntro.stageAction, 'lihat-bawah-ranjang');
  assert.equal(bedIntro.introSfx, 'cekikikan');

  const phoneRing = JANGAN_LIHAT_BELAKANG_SCRIPT.find((l) => l.id === 'p4-s2-05');
  assert.ok(phoneRing);
  assert.equal(phoneRing.cameraShot, 'object-phone');
  assert.equal(phoneRing.introSfx, 'telepon-dering');
  assert.equal(phoneRing.backsound, 'none');

  const wifeOnPhone = JANGAN_LIHAT_BELAKANG_SCRIPT.find(
    (l) => l.id === 'p4-s2-08'
  );
  assert.ok(wifeOnPhone);
  assert.equal(wifeOnPhone.speakerDisplayOverride, 'Suara Istri di Telepon');
  assert.equal(wifeOnPhone.mood, 'telepon');
  assert.equal(wifeOnPhone.backsound, 'none');

  const twistLine = JANGAN_LIHAT_BELAKANG_SCRIPT.find(
    (l) => l.id === 'p4-s2-10'
  );
  assert.ok(twistLine);
  assert.equal(twistLine.speakerDisplayOverride, 'PEREMPUAN MISTERIUS');
  assert.equal(twistLine.mood, 'teror-senyum');
  assert.equal(twistLine.istriExpression, 'teror-senyum');
  assert.equal(twistLine.stageAction, 'senyum-hitam');

  const cutToBlack = JANGAN_LIHAT_BELAKANG_SCRIPT.find(
    (l) => l.id === 'p4-s2-11'
  );
  assert.ok(cutToBlack);
  assert.equal(cutToBlack.blackoutScreen, true);
  assert.equal(cutToBlack.preDelayMs, 2000);
  assert.equal(cutToBlack.stageAction, 'cut-to-black');
  assert.equal(cutToBlack.introSfx, 'bisikan');
});

test('resolveContextualExpressions inferensi ekspresi horor & shot telepon dengan tepat', () => {
  const husbandWhisper = resolveContextualExpressions({
    speaker: 'suami',
    text: 'Sayang... jangan bergerak.',
    backsound: 'horror-night',
  });
  assert.equal(husbandWhisper.suamiExpression, 'berbisik');
  assert.equal(husbandWhisper.istriExpression, 'pucat');

  const imposterTwist = resolveContextualExpressions({
    speaker: 'istri',
    text: 'Mas... kamu kan yang ngajak aku tidur di sini...',
    backsound: 'horror-night',
  });
  assert.equal(imposterTwist.istriExpression, 'teror-senyum');
  assert.equal(imposterTwist.suamiExpression, 'ketakutan');
  assert.equal(imposterTwist.cameraShot, 'punchline-zoom');

  const phoneCallShot = resolveContextualExpressions({
    speaker: 'suami',
    text: 'Sayang... HP-ku berbunyi.',
    sfx: 'telepon-dering',
    backsound: 'none',
  });
  assert.equal(phoneCallShot.cameraShot, 'object-phone');

  assert.ok(getSfxDurationMs('piring-pecah') > 0);
  assert.ok(getSfxDurationMs('cekikikan') > 0);
  assert.ok(getSfxDurationMs('telepon-dering') > 0);
  assert.ok(getSfxDurationMs('bisikan') > 0);
  assert.ok(getSfxDurationMs('detak-jam') > 0);
});
