import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  GetProduct,
  GetProducts,
} from '../../../application/use-cases/queries';
import { respond } from '../http-error.mapper';
import { ParseIdPipe } from '../parse-id.pipe';
import { ProductResponse, toProductResponse } from '../responses';

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(
    @Inject(GetProducts) private readonly getProducts: GetProducts,
    @Inject(GetProduct) private readonly getProduct: GetProduct,
  ) {}

  @Get()
  @ApiOkResponse({
    type: [ProductResponse],
    description: 'Catalog with the stock available now',
  })
  async list() {
    return (await respond(this.getProducts.execute())).map(toProductResponse);
  }

  @Get(':id')
  @ApiOkResponse({ type: ProductResponse })
  @ApiNotFoundResponse({ description: 'Unknown or malformed id' })
  async one(@Param('id', new ParseIdPipe()) id: string) {
    return toProductResponse(await respond(this.getProduct.execute(id)));
  }
}
