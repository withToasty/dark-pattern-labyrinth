// Best-effort haptic tick. Android: Vibration API. iOS 18+ Safari: toggling a
// native <input type="checkbox" switch> produces a system haptic.
let label: HTMLLabelElement | null = null;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent);

export function haptic(ms = 8) {
  if (navigator.vibrate) {
    navigator.vibrate(ms);
    return;
  }
  if (!isIOS) return;
  if (!label) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.id = 'haptic-switch';
    label = document.createElement('label');
    label.htmlFor = input.id;
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
    box.append(input, label);
    document.body.append(box);
  }
  label.click();
}
