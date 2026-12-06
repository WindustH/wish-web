// Watch the same img that will be shown. An auto-sized, invisible img changes
// its box when the browser parses its header, often well before it finishes loading.
export function watchImageHeader(img: HTMLImageElement, accept: (size: readonly [number, number]) => void) {
  let observer: ResizeObserver | undefined;
  const stop = () => {
    observer?.disconnect();
    img.classList.remove('image-header-probe');
  };
  function read() {
    if (!img.naturalWidth || !img.naturalHeight) return false;
    stop();
    accept([img.naturalWidth, img.naturalHeight]);
    return true;
  }
  if (!read() && typeof ResizeObserver !== 'undefined') {
    img.classList.add('image-header-probe');
    observer = new ResizeObserver(read);
    observer.observe(img);
  }
  return stop;
}
