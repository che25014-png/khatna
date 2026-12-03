// يجمع كود السيرفر الحقيقي حتى يشتغل داخل المتصفح
const db = require('../server/db');
const { createApp, hashPassword } = require('../server/app');
const { seedData } = require('../server/seed-data');
const constants = require('../server/constants');
const geo = require('../server/geo');
const fs = require('fs');
window.AlmasarServer = { db, createApp, hashPassword, seedData, constants, geo, fs };
