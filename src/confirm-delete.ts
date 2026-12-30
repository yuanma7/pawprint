import { byId, closeOnBackdrop } from './dom';

const sheet = byId<HTMLDialogElement>('delete-sheet');
let onConfirm: () => void = () => {};

export function confirmDelete(title: string, text: string, button: string, confirmed: () => void): void {
  byId('delete-title').textContent = title;
  byId('delete-text').textContent = text;
  byId('confirm-delete').textContent = button;
  onConfirm = confirmed;
  sheet.showModal();
  byId('cancel-delete').focus();
}

byId('cancel-delete').addEventListener('click', () => sheet.close());
closeOnBackdrop(sheet);
byId('confirm-delete').addEventListener('click', () => {
  sheet.close();
  onConfirm();
});
