import { redirect } from 'next/navigation';

export default function Home() {
  // The workspace checks the session itself and sends signed-out visitors to /login.
  redirect('/app');
}
