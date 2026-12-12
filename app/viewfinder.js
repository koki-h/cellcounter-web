// The camera and canvas stay mounted. Only their presentation changes.
export function createViewfinder({ onEnter = () => {} } = {}) {
  const root = document.documentElement;
  const entry = document.getElementById('enter-viewfinder');
  const exitButton = document.getElementById('viewfinder-exit');
  const ui = document.getElementById('viewfinder-ui');
  const controls = document.getElementById('viewfinder-controls');
  const count = document.getElementById('count-panel');
  let active = false;
  let ownsFullscreen = false;
  let previousFocus;
  let previousScroll = { x: 0, y: 0 };
  let previousCountHidden = false;

  function leave({ releaseFullscreen = true } = {}) {
    if (!active) return;
    active = false;
    const release = releaseFullscreen && ownsFullscreen && document.fullscreenElement === root;
    ownsFullscreen = false;
    ui.hidden = true;
    document.body.classList.remove('is-viewfinder');
    entry.setAttribute('aria-expanded', 'false');
    count.hidden = previousCountHidden;
    document.getElementById('toggle-count').setAttribute('aria-pressed', String(!count.hidden));
    previousFocus?.focus({ preventScroll: true });
    window.scrollTo(previousScroll.x, previousScroll.y);
    if (release) document.exitFullscreen().catch(() => {});
  }

  function enter() {
    if (active) return;
    active = true;
    ownsFullscreen = false;
    previousFocus = document.activeElement;
    previousScroll = { x: window.scrollX, y: window.scrollY };
    previousCountHidden = count.hidden;
    count.hidden = false;
    controls.hidden = false;
    ui.hidden = false;
    document.body.classList.add('is-viewfinder');
    entry.setAttribute('aria-expanded', 'true');
    onEnter();
    exitButton.focus({ preventScroll: true });

    // iPhone Safari may not expose this API. The CSS view remains usable either way.
    if (document.fullscreenEnabled && root.requestFullscreen && !document.fullscreenElement) {
      try {
        root.requestFullscreen({ navigationUI: 'hide' }).then(() => {
          if (active) ownsFullscreen = document.fullscreenElement === root;
          else if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
        }).catch(() => {});
      } catch { /* Native fullscreen is an optional enhancement. */ }
    }
  }

  entry.addEventListener('click', enter);
  exitButton.addEventListener('click', () => leave());
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === root && active) ownsFullscreen = true;
    else if (active && ownsFullscreen) leave({ releaseFullscreen: false });
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !active || document.querySelector('dialog[open]')) return;
    if (!document.fullscreenElement) { event.preventDefault(); leave(); }
  });

  return {
    get active() { return active; },
    enter,
    leave,
    toggleControls() { controls.hidden = !controls.hidden; },
  };
}
