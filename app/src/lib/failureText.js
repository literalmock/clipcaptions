// What a person sees when a project fails. Messages written for people (plan
// limits, length limits) pass through; raw technical errors (spawn, ENOENT, file
// paths, stack traces) become one plain line. Admins still see the raw error in
// /admin and in the event log.
const TECHNICAL = /spawn|ENOENT|EACCES|ECONN|ETIMEDOUT|status code|\/Users\/|\/home\/|\/tmp\/|node_modules|at \w+ \(|TypeError|ReferenceError|SyntaxError|undefined|null/i;

export const failureText = (message, fallback = 'Something went wrong on our side. Try again.') => {
  if (!message) return fallback;
  if (TECHNICAL.test(message) || message.length > 180) return 'Something went wrong on our side. Try again.';
  return message;
};
