// Loaded into the site with NODE_OPTIONS=--require: writes every query with its values to QUERY_LOG
const { appendFileSync } = require('node:fs')
const file = process.env.QUERY_LOG
const { Client } = require(require.resolve('pg', { paths: [process.cwd(), require.resolve('@prisma/adapter-pg', { paths: [process.cwd()] })] }))
const query = Client.prototype.query
Client.prototype.query = function (config, values, ...more) {
  const text = typeof config === 'string' ? config : config?.text
  const given = Array.isArray(values) ? values : config?.values
  if (text) appendFileSync(file, JSON.stringify({ text, values: given ?? [] }) + '\n')
  return query.call(this, config, values, ...more)
}
