import { useSearchParams } from 'react-router-dom';
import { CrmFollowups } from '../components/CrmFollowups.jsx';
import { FollowupAnalysis } from '../components/FollowupAnalysis.jsx';
import { GmailFollowups } from '../components/GmailFollowups.jsx';
import { PageHeader } from '../components/ui.jsx';
import { useSession } from '../lib/session.js';

/** Who has not been followed up: the CRM (admins) and the person's own Gmail (everyone). */
export default function FollowupsPage() {
  const { user } = useSession();
  const [params] = useSearchParams();
  const isAdmin = user.role === 'admin';
  return (
    <>
      <PageHeader title="Follow-ups" />
      <div className="space-y-8">
        {isAdmin && <FollowupAnalysis />}
        <GmailFollowups signInError={params.get('error')} />
        {isAdmin && <CrmFollowups />}
      </div>
    </>
  );
}
