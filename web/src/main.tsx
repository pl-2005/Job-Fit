import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Workspace } from './app/Workspace'
import { createRoot } from 'react-dom/client'

const client = new QueryClient()

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <Workspace />
  </QueryClientProvider>,
)
