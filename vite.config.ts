import { attachRooms } from './server/rooms.mjs';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [{ name: 'cronic-rooms', configureServer(server) {
    if (server.config.mode==='relay' && server.httpServer) attachRooms(server.httpServer);
  } }],
});
