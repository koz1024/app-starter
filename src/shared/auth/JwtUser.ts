/** The signed-in user, loaded from the database on every request (see `Sessions`). */
export interface JwtUser {
  sub: number;
  email: string;
  role: string;
}
