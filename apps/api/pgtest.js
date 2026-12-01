const { Client } = require('pg');
const c = new Client({
  connectionString:
    'postgresql://adhocx_user:adhocx_password@localhost:5432/adhocx',
});
c.connect()
  .then(() => c.query('select version()'))
  .then((r) => {
    console.log('OK', r.rows[0].version.slice(0, 40));
    process.exit(0);
  })
  .catch((e) => {
    console.log('ERR', e.message);
    process.exit(1);
  });
