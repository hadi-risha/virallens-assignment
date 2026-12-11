import { AuthForm } from '@/components/AuthForm';

export const metadata = { title: 'Create account · Ask My Docs' };

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
