import type { Category } from "../config/Category"
import {getDomainStyle } from "../config/DomainStyle"


interface ICategoryProps {
    category : Category[],
    displayOne : boolean
}
const ListCategory = ({category, displayOne} : ICategoryProps) => {
    return (
        displayOne ?
            <p
            className={`badge ${getDomainStyle(category[0])} ml-2 mb-2 p-4 shadow-lg rounded-sm border-none badge-sm `}
            >
                {category[0]}
            </p>
        :
            category.map((categoryItem:Category) => (
                <p
                    key={categoryItem}
                    className={`badge ${getDomainStyle(categoryItem)} ml-0.5 mb-0.5 p-2 shadow-lg rounded-sm border-none badge-sm`}
                >
                    {categoryItem}
                </p>
            ))
        )
}

export default ListCategory;
