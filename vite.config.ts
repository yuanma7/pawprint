import { defineConfig } from 'vite';

// Three pages: the app, its privacy page, and the admin page for reported notes.
export default defineConfig({
  build: { rolldownOptions: { input: ['index.html', 'privacy.html', 'admin.html'] } },
});
