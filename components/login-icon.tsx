const shapes = {
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" /></>,
  enter: <><path d="M13 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5M3 12h13m-5-5 5 5-5 5" /></>,
  shield: <><path d="M12 2c2.5 2 5 3 8 3v6c0 5-3.3 8.2-8 11-4.7-2.8-8-6-8-11V5c3 0 5.5-1 8-3Z" /><path d="M9 12h6m-3-3v6" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2Zm4 0v-2a4 4 0 0 0-3-3.9M8 7a3 3 0 1 0 6 0 3 3 0 0 0-6 0Zm8-2a3 3 0 0 1 0 6" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5Zm9 9-9 5-9-5m18 4-9 5-9-5" /></>,
};

export function LoginIcon({ name }: { name: keyof typeof shapes }) {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{shapes[name]}</svg>;
}
