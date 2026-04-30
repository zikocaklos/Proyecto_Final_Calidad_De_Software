// backend/config/session.js
const session = require('express-session');

module.exports = session({
  secret: '1010150177', 
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false }
});
