import './style.css';

const status = document.querySelector<HTMLParagraphElement>('#status');

if (!status) {
  throw new Error('Missing #status element in index.html');
}

status.textContent = 'No walks logged yet';
