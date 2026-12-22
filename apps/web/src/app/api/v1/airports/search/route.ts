import { appDeps } from '../../../../../server/container';
import { handleSearchAirports } from '../../../../../server/handlers/travel';

export function GET(request: Request): Promise<Response> {
  return handleSearchAirports(request, appDeps());
}
