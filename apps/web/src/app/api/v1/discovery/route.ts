import { appDeps } from '../../../../server/container';
import { handleDiscovery } from '../../../../server/handlers/social';

export function GET(request: Request): Promise<Response> {
  return handleDiscovery(request, appDeps());
}
