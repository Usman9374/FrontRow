import { z } from 'zod'
import { apiFetch } from './client'
import { AuthResponse, User, type LoginBody, type RegisterBody } from './schemas'

export const authApi = {
  login: (body: LoginBody) => apiFetch('/auth/login', AuthResponse, { method: 'POST', body }),
  register: (body: RegisterBody) =>
    apiFetch('/auth/register', AuthResponse, { method: 'POST', body }),
  me: () => apiFetch('/auth/me', z.object({ user: User })),
  logout: () => apiFetch('/auth/logout', z.object({ ok: z.boolean() }), { method: 'POST' }),
}
