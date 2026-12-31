import { Download } from 'lucide-react';
import { useState } from 'react';
import { installSteps, promptInstall, useInstalled } from '../lib/install.js';
import { Button, Modal } from './ui.jsx';

/** Installs the website as an app. Hidden once it runs as one. */
export function InstallApp() {
  const installed = useInstalled();
  const [helpOpen, setHelpOpen] = useState(false);
  if (installed) return null;
  return (
    <>
      <Button variant="quiet" icon={Download} className="w-full" onClick={() => { if (!promptInstall()) setHelpOpen(true); }}>
        Install app
      </Button>
      {helpOpen && (
        <Modal title="Install app" onClose={() => setHelpOpen(false)}>
          <p className="text-sm text-muted">{installSteps()}</p>
        </Modal>
      )}
    </>
  );
}
