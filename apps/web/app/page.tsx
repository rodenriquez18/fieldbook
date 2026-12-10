import { redirect } from 'next/navigation';

/** Signed-in users land on "Today's work"; sign-in arrives with M2.2. */
export default function RootPage() {
  redirect('/today');
}
