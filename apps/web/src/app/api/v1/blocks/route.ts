import { appDeps } from '../../../../server/container';
import { handleBlock, handleListBlocks } from '../../../../server/handlers/social';

export function GET(request: Request): Promise<Response> {
  return handleListBlocks(request, appDeps());
}

export function POST(request: Request): Promise<Response> {
  return handleBlock(request, appDeps());
}
