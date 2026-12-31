import dotenv from 'dotenv';
import { normalizeEmail, setPassword, temporaryPassword } from '../server/auth';
import { one } from '../server/db';

// For an owner who is locked out: npm run reset-password -- owner@firm.in
dotenv.config();
const user = one<{ id: string }>('SELECT id FROM users WHERE email = ?', normalizeEmail(process.argv[2]));
if (!user) {
  console.error('No account has that email.');
  process.exit(1);
}
const password = temporaryPassword();
await setPassword(user.id, password, true);
console.log(`Temporary password: ${password}`);
