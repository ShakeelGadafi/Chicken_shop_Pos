const code = location.hash.slice(1);
const message = document.getElementById('message');
const take = document.getElementById('take');
const input = take.querySelector('input');
const say = (text, canTake) => {
  message.textContent = text;
  take.hidden = !canTake;
};

/** The same size as a picture chosen on the computer, see TakePhoto. */
const shrink = async (file) => {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  await image.decode();
  const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.6));
};

input.addEventListener('change', async () => {
  const [file] = input.files;
  if (!file) return;
  say('Sending...', false);
  let photo;
  try {
    photo = await shrink(file);
  } catch {
    input.value = ''; // else choosing the same picture again does nothing
    return say('This photo could not be read. Try again.', true);
  }
  input.value = '';
  try {
    const res = await fetch(code, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: photo });
    if (res.ok) return say('Sent. Look at the computer. You can close this page.', false);
    if (res.status === 404) return say('This code has ended. Make a new one on the computer and scan it.', false);
    say('The photo was not sent. Try again.', true);
  } catch {
    say('The computer did not answer. Check that the phone is on the shop Wi-Fi, then try again.', true);
  }
});

if (!code) say('Scan the code on the computer to open this page.', false);
