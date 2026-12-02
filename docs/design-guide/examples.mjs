const select = document.querySelector('#palette-select');
if (select) {
  const response = await fetch('palettes.json');
  const palettes = await response.json();
  const specimen = document.querySelector('#palette-specimen');
  const appearance = document.querySelector('#appearance-select');
  const tokens = ['canvas','surface','ink','muted','line','soft','accent','selected','stage'];
  function paint() {
    const values = palettes[select.value][appearance.value];
    tokens.forEach((token,index) => specimen.style.setProperty(`--${token}`,values[index]));
    specimen.style.colorScheme = appearance.value;
    specimen.style.color = 'var(--ink)';
    const strip = specimen.querySelector('.token-strip');
    strip.replaceChildren(...tokens.map((token,index) => {
      const swatch = document.createElement('span');
      swatch.style.background = values[index];
      swatch.title = `${token}: ${values[index]}`;
      return swatch;
    }));
  }
  select.addEventListener('change',paint);appearance.addEventListener('change',paint);paint();
  specimen.querySelectorAll('.segments button').forEach(button => button.addEventListener('click',()=>{
    specimen.querySelectorAll('.segments button').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
    document.querySelector('#specimen-feedback').textContent = `${button.textContent} selected. Fill, border, and weight change together.`;
  }));
  document.querySelector('#specimen-apply').addEventListener('click',()=>{
    document.querySelector('#specimen-feedback').textContent = 'Example confirmation. This specimen does not edit an image.';
    navigator.vibrate?.(8);
  });
}
const video=document.querySelector('#cut-video');
document.querySelector('#replay-cut')?.addEventListener('click',()=>{video.currentTime=0;video.play().catch(()=>{});});
const patterns={tick:5,confirm:8,delete:12};
document.querySelectorAll('[data-haptic]').forEach(button=>button.addEventListener('click',()=>{
  const kind=button.dataset.haptic;
  const accepted=navigator.vibrate?.(patterns[kind]);
  document.querySelector('#haptic-feedback').textContent = `${kind}: ${patterns[kind]}ms browser pattern requested. ${accepted?'The browser accepted the request; device settings determine what you feel.':'Vibration is unavailable or was declined in this browser.'}`;
}));
