import { visit } from './gw'
await visit('admin', async (r) => {
  await r.goto('/login')
  await r.dump('login page (already logged in?)')
}, { fresh: true })
await visit('admin', async (r) => {
  await r.goto('/')
  await r.dump('first page of admin')
  await r.controls()
  await r.shot('a01-admin-first-page')
  await r.shot('a01-admin-first-screen', { full: false })
})
