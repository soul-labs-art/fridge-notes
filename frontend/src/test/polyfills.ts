// jsdom has no AnimationEvent, and without it React listens for the vendor-prefixed `webkitAnimationEnd` instead of
// `animationend`. Browsers have it: define it first so tests see the same event names the browsers fire.
if (!('AnimationEvent' in window)) {
  Object.defineProperty(window, 'AnimationEvent', { configurable: true, value: class AnimationEvent extends Event {} })
}

// jsdom has the `popover` attribute but not showPopover(): a closed popover is display:none there, as in a browser.
if (!('showPopover' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'showPopover', {
    configurable: true,
    value(this: HTMLElement) {
      this.style.display = 'block'
    },
  })
}
