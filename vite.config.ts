import { defineConfig } from 'vite';

// Two pages: the app, and the admin page for reported notes.
export default defineConfig({
  build: { rolldownOptions: { input: ['index.html', 'admin.html'] } },
});
