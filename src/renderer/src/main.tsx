import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'

/*
 * 主题要在 React 挂载前就套上 —— 否则第一帧会白一下，
 * 顶栏那个太阳/月亮图标也会读到空值、第一次点反倒是反的。
 */
const savedTheme = localStorage.getItem('mistakeTheme')
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
document.documentElement.dataset.theme =
  savedTheme === 'dark' || (!savedTheme && prefersDark) ? 'dark' : 'light'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
