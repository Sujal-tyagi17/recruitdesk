// Demo users. There is no real login: the frontend lets you switch between
// these people so you can see permissions in action. Each request sends the
// user's token as "Authorization: Bearer <token>" and the server looks the
// user up here. In a real product this would be proper auth (sessions/JWT).
export const USERS = [
  { id: 'u_asha', name: 'Asha', title: 'Head of Talent', role: 'admin', token: 'demo-asha' },
  { id: 'u_riya', name: 'Riya', title: 'Tech Recruiter', role: 'recruiter', token: 'demo-riya' },
  { id: 'u_karan', name: 'Karan', title: 'Business Recruiter', role: 'recruiter', token: 'demo-karan' },
  { id: 'u_dev', name: 'Dev', title: 'Interviewer', role: 'viewer', token: 'demo-dev' },
];

export function findUserByToken(token) {
  return USERS.find((u) => u.token === token) || null;
}

export const publicUser = ({ token, ...rest }) => rest;
