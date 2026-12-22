import { createServer } from 'node:http'
import { attachCloud } from '../server/cloud.js'
const server = createServer((req,res) => {
  res.setHeader('Cache-Control','no-store')
  res.writeHead(200,{'Content-Type':'application/json'})
  res.end(JSON.stringify({service:'Rift Rush',transport:'websocket',shared:true}))
})
attachCloud(server,process.env.DATABASE_URL_UNPOOLED)
export default server
