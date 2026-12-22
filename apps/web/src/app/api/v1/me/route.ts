import { accountDeps, appDeps } from '../../../../server/container';
import { handleGetMe } from '../../../../server/handlers/me';
import { handleUpdateProfile } from '../../../../server/handlers/travel';

export function GET(request: Request): Promise<Response> {
  return handleGetMe(request, accountDeps());
}

export function PATCH(request: Request): Promise<Response> {
  return handleUpdateProfile(request, appDeps());
}
