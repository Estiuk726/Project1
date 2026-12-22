import { appDeps } from '../../../../../server/container';
import { handleFlightLookup } from '../../../../../server/handlers/travel';

export function GET(request: Request): Promise<Response> {
  return handleFlightLookup(request, appDeps());
}
