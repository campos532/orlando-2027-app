import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'

// The store hydrates when state/store is first imported, which App does above this line; nothing here
// may touch storage before that, or a saved trip could be overwritten by an empty one.
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
