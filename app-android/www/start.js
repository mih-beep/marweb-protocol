// Starts the embedded Node.js engine, then shows the interface it serves on
// 127.0.0.1. The address carries the token that keeps other applications out.
const french = navigator.language.startsWith('fr');
const status = document.querySelector('#status');
const say = (fr, en) => (status.textContent = french ? fr : en);
const failed = (reason) => say(`MARWEB n’a pas pu démarrer : ${reason}`, `MARWEB could not start: ${reason}`);

async function start() {
  const nodejs = window.Capacitor?.Plugins?.Nodejs;
  if (!nodejs) return failed(french ? 'moteur Node.js absent de cette version' : 'no Node.js engine in this build');
  say('Démarrage…', 'Starting…');
  await nodejs.addListener('message', ({ eventName, args }) => {
    const value = [args].flat()[0];
    if (eventName === 'url') window.location.replace(value);
    else if (eventName === 'failed') failed(value);
  });
  // The engine starts once per launch: a page shown again only asks for the address.
  const { ready } = await nodejs.isReady();
  if (ready) await nodejs.send({ eventName: 'where', args: [] });
  else await nodejs.start();
}

start().catch((error) => failed(error.message));
