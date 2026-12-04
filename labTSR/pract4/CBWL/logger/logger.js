const {zmq, lineaOrdenes, traza, error, adios, creaPuntoConexion, conecta, ponLogger} = require('../tsr')
lineaOrdenes("loggerPort filename")
// logger in NodeJS
// First argument is port number for incoming messages
// Second argument is file path for appending log entries

const fs = require('fs');
let log = zmq.socket('pull')

let slogger = zmq.socket('push')
conecta(slogger, loggerHost, loggerPort)

ponLogger(slogger)

log.on('message', (text) => {fs.appendFileSync(filename, text+'\n')})
