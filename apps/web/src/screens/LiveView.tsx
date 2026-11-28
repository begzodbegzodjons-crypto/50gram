import { Radio } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { LiveStudioView } from '@/features/live';
import { engine, live } from '@/runtime';

export function LiveView() {
  const [params] = useSearchParams();
  const channelId = params.get('channel');

  return (
    <div className="page-container live-view">
      <div className="page-heading">
        <div>
          <h1>Jonli efir</h1>
          <p>
            {channelId
              ? 'Guruh kanalida jonli efir boshlaysiz'
              : 'Kamerani yoqing, tomoshabin va mehmonlarni taklif qiling'}
          </p>
        </div>
        <span className="badge badge-live"><Radio size={13} /> Jonli</span>
      </div>
      <LiveStudioView feature={live} engine={engine} channelId={channelId} />
    </div>
  );
}
