import { appDeps } from '../../../../../server/container';
import { handleListCountries } from '../../../../../server/handlers/travel';

export function GET(request: Request): Promise<Response> {
  return handleListCountries(request, appDeps());
}
