import type { Queryable } from '../../../db/pool.js';
import type { AuthUser, Role } from './types.js';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  password_hash: string;
  is_active: boolean;
}

export interface UserRecord extends AuthUser {
  passwordHash: string;
  isActive: boolean;
}

const toRecord = (row: UserRow): UserRecord => ({
  id: row.id,
  email: row.email,
  fullName: row.full_name,
  role: row.role,
  passwordHash: row.password_hash,
  isActive: row.is_active,
});

export const toAuthUser = ({ id, email, fullName, role }: UserRecord): AuthUser => ({
  id,
  email,
  fullName,
  role,
});

const COLUMNS = 'id, email, full_name, role, password_hash, is_active';

export async function findUserByEmail(db: Queryable, email: string): Promise<UserRecord | null> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM los.users WHERE email = $1`, [
    email,
  ]);
  return rows[0] ? toRecord(rows[0]) : null;
}

export async function findUserById(db: Queryable, id: string): Promise<UserRecord | null> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM los.users WHERE id = $1`, [id]);
  return rows[0] ? toRecord(rows[0]) : null;
}

export async function insertUser(
  db: Queryable,
  user: { email: string; fullName: string; passwordHash: string; role: Role },
): Promise<UserRecord> {
  const { rows } = await db.query<UserRow>(
    `INSERT INTO los.users (email, full_name, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
    [user.email, user.fullName, user.passwordHash, user.role],
  );
  return toRecord(rows[0]!);
}
