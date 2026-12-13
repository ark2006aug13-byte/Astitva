import { redirect } from 'next/navigation';

export default function DeprecatedApplicationPortalRoute() {
  redirect('/applications');
}
