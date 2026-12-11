import assert from 'node:assert/strict';
import test from 'node:test';
import { HOROR_KOCAK_SCRIPT } from './hororKocakScript';
import { BUILTIN_PROJECTS } from './projects';
import { resolveContextualExpressions } from '../utils/expressionContext';
import { getSfxDurationMs } from '../utils/soundEffects';

test('Projek 5 "Pocong Nyasar di Pos Ronda!" terdaftar lengkap di BUILTIN_PROJECTS', () => {
  const proj = BUILTIN_PROJECTS.find(
    (p) => p.id === 'pocong-nyasar-pos-ronda'
  );
  assert.ok(proj, 'Projek 5 harus terdaftar di BUILTIN_PROJECTS');
  assert.equal(proj.projectNumber, 5);
  assert.equal(proj.castMode, 'horor-kocak');
  assert.equal(proj.leftCharacter.id, 'jaka');
  assert.equal(proj.rightCharacter.id, 'pocong');
  assert.equal(proj.scenes.length, 2);
  assert.equal(proj.scenes[0].id, 'pos-ronda');
  assert.equal(proj.scenes[1].id, 'gang-pisang');
  assert.equal(proj.lines.length, 17);
  assert.equal(proj.lines.length, HOROR_KOCAK_SCRIPT.length);
  assert.equal(
    proj.socialCaption,
    'Awalnya merinding dengar suara lompatan jam 1 malam... eh ujungnya malah curhat soal lapak pohon pisang dan tahu bulat! 👻🥟😂\n\nTag temanmu yang kalau ronda malam lebih takut sama gorengan dingin daripada pocong!'
  );
});

test('Naskah Scene 1 & Scene 2 memiliki 14 dialog berucap dan kartu punchline penutup', () => {
  const spokenLines = HOROR_KOCAK_SCRIPT.filter(
    (l) => l.speaker !== 'none' && l.text.trim().length > 0
  );
  assert.equal(spokenLines.length, 14);

  const scene1Intro = HOROR_KOCAK_SCRIPT.find((l) => l.id === 'p5-s1-01');
  assert.ok(scene1Intro);
  assert.equal(scene1Intro.suggestedScene, 'pos-ronda');
  assert.equal(scene1Intro.introSfx, 'pocong-loncat');

  const kentonganPanic = HOROR_KOCAK_SCRIPT.find((l) => l.id === 'p5-s1-04');
  assert.ok(kentonganPanic);
  assert.equal(kentonganPanic.speaker, 'jaka');
  assert.equal(kentonganPanic.introSfx, 'kentongan');
  assert.equal(kentonganPanic.mood, 'panik');

  const scene2Intro = HOROR_KOCAK_SCRIPT.find((l) => l.id === 'p5-s2-01');
  assert.ok(scene2Intro);
  assert.equal(scene2Intro.suggestedScene, 'gang-pisang');
  assert.equal(scene2Intro.introSfx, 'cekikikan');

  const fourthWallRealization = HOROR_KOCAK_SCRIPT.find(
    (l) => l.id === 'p5-s2-06'
  );
  assert.ok(fourthWallRealization);
  assert.equal(fourthWallRealization.cameraShot, 'camera-fourth-wall');
  assert.equal(fourthWallRealization.speaker, 'jaka');

  const endingCard = HOROR_KOCAK_SCRIPT[HOROR_KOCAK_SCRIPT.length - 1];
  assert.equal(endingCard.id, 'p5-s2-08');
  assert.equal(endingCard.speaker, 'none');
  assert.equal(endingCard.introSfx, 'kentongan');
  assert.equal(
    endingCard.endingCardText,
    'DUNIA GAIB BOLEH SERAM, TAPI HARGA TAHU BULAT TETAP LIMA RATUSAN! 👻🥟'
  );
});

test('resolveContextualExpressions mendukung karakter Bang Jaka & Mas Pocong serta durasi SFX baru', () => {
  const jakaPanic = resolveContextualExpressions({
    speaker: 'jaka',
    text: 'ALLAHUAKBAR! POCONG! Tolong?!',
    sfx: 'kentongan',
    backsound: 'horror-night',
  });
  assert.equal(jakaPanic.jakaExpression, 'panik');
  assert.equal(jakaPanic.pocongExpression, 'galau');
  assert.equal(jakaPanic.cameraShot, 'camera-fourth-wall');

  const jakaSkeptical = resolveContextualExpressions({
    speaker: 'jaka',
    text: 'Halah, alasan! Kamu pasti pakai seprai hotel.',
    backsound: 'comedy-home',
  });
  assert.equal(jakaSkeptical.jakaExpression, 'sok-berani');
  assert.equal(jakaSkeptical.cameraShot, 'closeup-jaka');

  const pocongPunchline = resolveContextualExpressions({
    speaker: 'pocong',
    text: 'Lah... emang kalau meninggal langsung nggak boleh beli tahu bulat, Bang?',
    sfx: 'laugh',
    backsound: 'comedy-home',
  });
  assert.equal(pocongPunchline.pocongExpression, 'cengengesan');
  assert.equal(pocongPunchline.jakaExpression, 'panik');
  assert.equal(pocongPunchline.cameraShot, 'punchline-zoom');

  const silentJump = resolveContextualExpressions({
    speaker: 'none',
    text: '',
    sfx: 'pocong-loncat',
    backsound: 'horror-night',
  });
  assert.equal(silentJump.suggestedCue, 'BOING! BOING!');

  assert.ok(getSfxDurationMs('kentongan') > 0);
  assert.ok(getSfxDurationMs('pocong-loncat') > 0);
});
