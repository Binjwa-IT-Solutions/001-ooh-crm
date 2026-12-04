'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

import { RequireAuth } from '@/shared/auth/require-auth';
import { Spinner } from '@/shared/ui';

/**
 * New people are added through the employee form (/employees/new), which also
 * creates their login and role. This old URL just sends people there.
 */
function RedirectToAddEmployee() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/employees/new');
  }, [router]);
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner label="Opening Add employee…" />
    </div>
  );
}

export default function NewUserPage() {
  return (
    <RequireAuth permission="users.create">
      <RedirectToAddEmployee />
    </RequireAuth>
  );
}
