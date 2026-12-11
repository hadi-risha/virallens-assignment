import { AuthForm } from '@/components/AuthForm';

export const metadata = { title: 'Sign in · Ask My Docs' };

export default function LoginPage() {
  return <AuthForm mode="login" />;
}
