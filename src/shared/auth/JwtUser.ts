/** The signed-in user, loaded from the database on every request (see `Sessions`). */
export interface JwtUser {
  sub: number;
  email: string;
  role: string;
  name: string | null;
  /** An IANA zone name; `null` until the browser has sent one. */
  timezone: string | null;
}
