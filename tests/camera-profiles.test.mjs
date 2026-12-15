import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMERA_PROFILES, DEFAULT_CAMERA_PROFILE, cameraProfile, cameraConstraints,
  readCameraProfile, writeCameraProfile, captureProfileStatus,
} from '../app/camera-profiles.js';

test('four profiles separate aspect ratio and frame rate, defaulting to the requested experiment', () => {
  assert.equal(DEFAULT_CAMERA_PROFILE, '4:3-15');
  assert.deepEqual(new Set(CAMERA_PROFILES.map(profile => profile.id)), new Set(['4:3-15', '16:9-30', '16:9-15', '4:3-30']));
  assert.equal(cameraProfile('obsolete').id, DEFAULT_CAMERA_PROFILE);
  for (const profile of CAMERA_PROFILES) {
    assert.equal(profile.width / profile.height, profile.aspectRatio);
    assert.equal(`${profile.aspectLabel}-${profile.frameRate}`, profile.id);
  }
});

test('camera requests cap frame size and frame rate without hard-coding portrait geometry', () => {
  const constraints = cameraConstraints('4:3-15');
  assert.equal(constraints.audio, false);
  assert.deepEqual(constraints.video.facingMode, { ideal: 'environment' });
  assert.equal('deviceId' in constraints.video, false);
  assert.deepEqual(constraints.video.width, { ideal: 1920, max: 1920 });
  assert.deepEqual(constraints.video.height, { ideal: 1440, max: 1920 });
  assert.deepEqual(constraints.video.aspectRatio, { ideal: 4 / 3 });
  assert.deepEqual(constraints.video.frameRate, { ideal: 15, max: 15 });
  const selected = cameraConstraints('16:9-30', 'chosen-camera');
  assert.deepEqual(selected.video.deviceId, { exact: 'chosen-camera' });
  assert.equal('facingMode' in selected.video, false);
  assert.equal(selected.video.height.ideal, 1080);
  assert.deepEqual(selected.video.frameRate, { ideal: 30, max: 30 });
  constraints.video.frameRate.max = 1;
  assert.equal(cameraConstraints('4:3-15').video.frameRate.max, 15);
});

test('portrait or lower resolution captures satisfy the same profile without claiming exact pixels', () => {
  const portrait = captureProfileStatus('4:3-15', { width: 1440, height: 1920, aspectRatio: 0.75, frameRate: 15 });
  assert.deepEqual(portrait, {
    matches: true, text: '実際の取得: 1440 × 1920 px · 15 fps · 4:3', issues: [],
  });
  const lower = captureProfileStatus('4:3-15', { width: 640, height: 480, frameRate: 14.99 });
  assert.equal(lower.matches, true);
  assert.match(lower.text, /640 × 480 px/);
  assert.equal(captureProfileStatus('16:9-30', { width: 1080, height: 1920, frameRate: 29.97 }).matches, true);
});

test('an ignored aspect ratio or frame-rate request is reported as a mismatch', () => {
  const wrongAspect = captureProfileStatus('4:3-15', { width: 1080, height: 1920, frameRate: 15 });
  assert.equal(wrongAspect.matches, false);
  assert.match(wrongAspect.issues.join(' '), /4:3.*16:9/);
  const wrongFps = captureProfileStatus('4:3-15', { width: 1440, height: 1920, frameRate: 30 });
  assert.equal(wrongFps.matches, false);
  assert.match(wrongFps.issues.join(' '), /15fps.*30fps/);
  assert.equal(captureProfileStatus('4:3-15', { width: 1920, height: 1440, frameRate: 14.5 }).matches, true);
  assert.equal(captureProfileStatus('4:3-15', { width: 1920, height: 1440, frameRate: 14.4 }).matches, false);
});

test('missing settings never report success, but a known mismatch remains actionable', () => {
  assert.equal(captureProfileStatus('4:3-15', null).matches, null);
  assert.equal(captureProfileStatus('4:3-15', { frameRate: 15, aspectRatio: 4 / 3 }).matches, null);
  assert.equal(captureProfileStatus('4:3-15', { width: 1920, height: 1440 }).matches, null);
  assert.equal(captureProfileStatus('4:3-15', { frameRate: 30 }).matches, false);
  assert.equal(captureProfileStatus('4:3-15', { aspectRatio: 9 / 16 }).matches, false);
  assert.equal(captureProfileStatus('4:3-15', { width: 1920, height: 1440, frameRate: NaN }).matches, null);
  assert.equal(captureProfileStatus('4:3-15', { width: 0, height: Infinity, frameRate: 0 }).matches, null);
});

test('contradictory reported dimensions and aspect ratio are visible in diagnostics', () => {
  const status = captureProfileStatus('4:3-15', { width: 1920, height: 1440, frameRate: 15, aspectRatio: 16 / 9 });
  assert.equal(status.matches, false);
  assert.match(status.issues.join(' '), /一致していません/);
});

test('capture preferences stay separate from processing settings and tolerate blocked storage', () => {
  const items = new Map([['cellcounter-web:camera-test:settings:v1', 'unchanged']]);
  const storage = { getItem: key => items.get(key), setItem: (key, value) => items.set(key, value) };
  assert.equal(readCameraProfile(storage), DEFAULT_CAMERA_PROFILE);
  assert.equal(writeCameraProfile(storage, '16:9-15'), true);
  assert.equal(readCameraProfile(storage), '16:9-15');
  assert.equal(items.get('cellcounter-web:camera-test:capture-profile:v1'), '16:9-15');
  assert.equal(items.get('cellcounter-web:camera-test:settings:v1'), 'unchanged');
  items.set('cellcounter-web:camera-test:capture-profile:v1', '{broken');
  assert.equal(readCameraProfile(storage), DEFAULT_CAMERA_PROFILE);
  const denied = { getItem() { throw Error('Blocked'); }, setItem() { throw Error('Blocked'); } };
  assert.equal(readCameraProfile(denied), DEFAULT_CAMERA_PROFILE);
  assert.equal(writeCameraProfile(denied, '4:3-30'), false);
  assert.equal(readCameraProfile(null), DEFAULT_CAMERA_PROFILE);
  assert.equal(writeCameraProfile(null, '4:3-30'), false);
});
