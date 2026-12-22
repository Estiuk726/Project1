import { appDeps } from '../../../../../server/container';
import { handleManualFlight } from '../../../../../server/handlers/travel';

export function POST(request: Request): Promise<Response> {
  return handleManualFlight(request, appDeps());
}
