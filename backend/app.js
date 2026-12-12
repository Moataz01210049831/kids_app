// cPanel "Setup Node.js App" startup file. The hosting (LiteSpeed / Passenger) runs this file;
// it only loads the compiled NestJS app. Build first with `npm run build`.
require('./dist/main.js');
