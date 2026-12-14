import ssl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// HTTPS is mandatory: without a secure context, iOS and Android do not give access to the camera.
export default defineConfig({ base: './', plugins: [react(), ssl()], build: { target: 'safari16', assetsInlineLimit: 0 } })
