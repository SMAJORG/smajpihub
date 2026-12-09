import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './design-tokens.css' // Global design tokens
import './i18n'
import './localization/rtl.css'
import './pages/private/communityAutoHide.css'
import App from './App.tsx'
import { AuthProvider } from './contexts/AuthContext'

const savedTheme = window.localStorage.getItem('smaj_private_theme_mode') || window.localStorage.getItem('smaj_public_theme')
const initialTheme = savedTheme === 'dark' ? 'dark' : 'light'
document.documentElement.dataset.theme = initialTheme
document.documentElement.dataset.privateTheme = initialTheme

if ('scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual'
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => undefined))
}

const redirectPath = window.sessionStorage.getItem('smaj_redirect_path')
if (redirectPath) {
  window.sessionStorage.removeItem('smaj_redirect_path')
  window.history.replaceState(null, '', redirectPath)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
)
