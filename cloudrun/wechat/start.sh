#!/bin/sh
set -e
export PORT=9000
export NODE_ENV=production
exec node server.js
