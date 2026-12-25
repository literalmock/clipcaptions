// Better Auth stores roles as a comma-separated string ("admin" or "admin,user").
export const isAdmin = (user) =>
  String(user?.role || '')
    .split(',')
    .map((r) => r.trim())
    .includes('admin');
