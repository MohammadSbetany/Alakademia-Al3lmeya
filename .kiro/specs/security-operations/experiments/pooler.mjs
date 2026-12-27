import pg from './lab/node_modules/pg/lib/index.js'
const options = '-c TimeZone=UTC -c lock_timeout=5000 -c idle_in_transaction_session_timeout=15000'
const show = async (name, config) => { const c = new pg.Client({ user: 'alakademia_app', password: 'lab_app_pw', host: '127.0.0.1', database: 'alakademia_test_academics_live', ...config }); c.on('error', () => {})
  try { await c.connect(); const o = {}; for (const s of ['TimeZone', 'lock_timeout', 'idle_in_transaction_session_timeout']) o[s] = Object.values((await c.query(`SHOW ${s}`)).rows[0])[0]; console.log(name, JSON.stringify(o)); await c.end() } catch (e) { console.log(name, 'ERROR', e.message) } }
await show('direct, with options     ', { port: 55433, options }); await show('direct, no options       ', { port: 55433 })
await show(process.argv[2] + ', with options', { port: 6543, options }); await show(process.argv[2] + ', no options', { port: 6543 })
