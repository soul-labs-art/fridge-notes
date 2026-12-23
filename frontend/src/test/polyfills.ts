// jsdom has no AnimationEvent, and without it React listens for the vendor-prefixed `webkitAnimationEnd` instead of
// `animationend`. Browsers have it: define it first so tests see the same event names the browsers fire.
if (!('AnimationEvent' in window)) {
  Object.defineProperty(window, 'AnimationEvent', { configurable: true, value: class AnimationEvent extends Event {} })
}
